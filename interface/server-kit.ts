/**
 * What the server and its route plugins share: request errors, which paths are open without a login, the activity log
 * and the built dashboard's files. No routes here; those are the plugins in route-plugins/.
 */
import http from 'node:http';
import path from 'node:path';
import { UserProfileStore } from '../models && skills/core/user-profile-store.js';
import { fileURLToPath } from 'node:url';
import { injectAmbient } from './ambient.js';
import { isAccountsPublicRoute } from './accounts-routes.js';
import { readFile } from 'node:fs/promises';
import { statSync } from 'node:fs';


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
export const DASHBOARD_DIR = fileURLToPath(new URL('..', import.meta.url));
export const DASHBOARD_PAGES = ['/app', '/builder', '/desktop'];
export const DASHBOARD_FILES = new Set(['/favicon.svg', '/robots.txt', '/welcome.html']);
export const DASHBOARD_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm', '.map': 'application/json',
};
export const DASHBOARD_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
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
export async function serveDashboard(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): Promise<boolean> {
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
export let userProfile: UserProfileStore | null = null;
export const profileSynced = new WeakSet<object>();
export async function profileWithMemory() {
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
export interface ActivityEvent {
  id: number;
  kind: 'chat';
  status: 'running' | 'ok' | 'error';
  title: string;
  detail?: string;
  startedAt: number;
  endedAt?: number;
}
export const ACTIVITY_MAX = 300;
export const activityLog: ActivityEvent[] = [];
export let activitySeq = 0;
export function activityStart(title: string, detail?: string): ActivityEvent {
  const event: ActivityEvent = { id: ++activitySeq, kind: 'chat', status: 'running', title, detail, startedAt: Date.now() };
  activityLog.push(event);
  if (activityLog.length > ACTIVITY_MAX) activityLog.splice(0, activityLog.length - ACTIVITY_MAX);
  return event;
}
export function activityEnd(event: ActivityEvent, ok: boolean, detail?: string): void {
  event.status = ok ? 'ok' : 'error';
  event.endedAt = Date.now();
  if (detail !== undefined) event.detail = detail;
}
export function clip(text: unknown, max = 400): string {
  const s = typeof text === 'string' ? text : JSON.stringify(text) ?? '';
  return s.length > max ? `${s.slice(0, max)}…` : s;
}
