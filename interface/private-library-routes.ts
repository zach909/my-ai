/**
 * HTTP routes for the private library (models && skills/core/private-library.ts).
 *
 * All of them sit behind the server's normal gate and are for the owner or an
 * admin only. They have their own prefix on purpose: /api/store/<kind>/<name>
 * is readable without a password, and nothing private may ever match it.
 *
 *   GET    /api/private-library                          {dir, kinds, labels, items}
 *   POST   /api/private-library                          {kind, name, title?, description?, author?, files, remove?, create?}
 *   POST   /api/private-library/copy                     {kind, name}      keep a private copy of a published item
 *   GET    /api/private-library/:kind/:name
 *   DELETE /api/private-library/:kind/:name
 *   GET    /api/private-library/:kind/:name/file/<path>
 *   POST   /api/private-library/:kind/:name/use          install it here (apply it, for a mod); publishes nothing
 *   POST   /api/private-library/:kind/:name/stop         undo that
 *   POST   /api/private-library/:kind/:name/publish      {confirm: true, overwrite?}   the only way out
 *
 * A nested wiki page's :name has dots where the page name has slashes.
 */

import type http from 'node:http';
import {
  copyToPrivate, deletePrivate, getPrivate, LIBRARY_KIND_LABELS, LIBRARY_KINDS, listPrivate, privateLibraryRoot,
  PrivateLibraryError, publishPrivate, readPrivateFile, savePrivate, stopUsing, usePrivate,
} from '../models && skills/core/private-library.js';
import { ModApplyError } from '../models && skills/core/mod-apply.js';
import { PromptingSkillError } from '../models && skills/core/prompting-skills.js';
import { SkillUploadError } from '../models && skills/core/skill-upload-store.js';
import { StoreError, type StoreFile } from '../models && skills/core/store.js';
import { StoreInstallError } from '../models && skills/core/store-install.js';
import { isOwnerOrAdmin } from '../models && skills/core/user-context.js';
import { WikiNameError } from '../models && skills/core/wiki-store.js';
import { activateInstalled } from './store-activation.js';

const PREFIX = '/api/private-library';
/** An item holds up to 32 MB, sent as base64 inside JSON. */
const MAX_BODY = 48 * 1024 * 1024;

export interface PrivateLibraryContext {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  pathname: string;
  method: string;
  parseBody(req: http.IncomingMessage, maxBytes?: number): Promise<unknown>;
  sendJson(res: http.ServerResponse, data: unknown, status?: number): void;
}

export const isPrivateLibraryRoute = (pathname: string): boolean => pathname === PREFIX || pathname.startsWith(`${PREFIX}/`);

const statusOf = (err: unknown): number => {
  if (err instanceof PrivateLibraryError) return err.status;
  if ([StoreError, StoreInstallError, ModApplyError, PromptingSkillError, SkillUploadError, WikiNameError, SyntaxError].some(k => err instanceof k)) return 400;
  const status = (err as { status?: unknown })?.status;
  return typeof status === 'number' ? status : 500;
};

/** Returns true when the route was handled. */
export async function handlePrivateLibraryRoutes(ctx: PrivateLibraryContext): Promise<boolean> {
  if (!isPrivateLibraryRoute(ctx.pathname)) return false;
  if (!isOwnerOrAdmin()) {
    ctx.sendJson(ctx.res, { error: 'Only the owner or an admin can open the private library.' }, 403);
    return true;
  }
  try {
    await route(ctx);
  } catch (err) {
    ctx.sendJson(ctx.res, {
      error: err instanceof Error ? err.message : String(err),
      ...(err instanceof PrivateLibraryError && err.code ? { code: err.code } : {}),
    }, statusOf(err));
  }
  return true;
}

async function route(ctx: PrivateLibraryContext): Promise<void> {
  const { pathname, method, req, res } = ctx;
  const send = (data: unknown, status = 200): void => ctx.sendJson(res, data, status);
  const body = async (max?: number): Promise<Record<string, unknown>> => {
    const b = await ctx.parseBody(req, max);
    return b && typeof b === 'object' && !Array.isArray(b) ? b as Record<string, unknown> : {};
  };
  const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

  if (pathname === PREFIX && method === 'GET') {
    return send({ dir: privateLibraryRoot(), kinds: LIBRARY_KINDS, labels: LIBRARY_KIND_LABELS, items: listPrivate() });
  }
  if (pathname === PREFIX && method === 'POST') {
    const b = await body(MAX_BODY);
    if (typeof b.kind !== 'string' || typeof b.name !== 'string') throw new PrivateLibraryError('Expected "kind" and "name" strings.');
    return send(savePrivate({
      kind: b.kind, name: b.name, title: text(b.title), description: text(b.description), author: text(b.author),
      files: Array.isArray(b.files) ? b.files as StoreFile[] : [],
      remove: Array.isArray(b.remove) ? b.remove.filter((f): f is string => typeof f === 'string') : [],
      create: b.create === true,
    }), 201);
  }
  if (pathname === '/api/private-library/copy' && method === 'POST') {
    const b = await body();
    if (typeof b.kind !== 'string' || typeof b.name !== 'string') throw new PrivateLibraryError('Expected "kind" and "name" strings.');
    return send(await copyToPrivate(b.kind, b.name), 201);
  }

  const m = /^\/api\/private-library\/([a-z-]+)\/([A-Za-z0-9._-]+)(?:\/(use|stop|publish|file\/(.+)))?$/.exec(pathname);
  if (m) {
    const [, kind, name, action, rawFile] = m;
    if (!action && method === 'GET') return send(getPrivate(kind, name));
    if (!action && method === 'DELETE') return send(deletePrivate(kind, name));
    if (rawFile && method === 'GET') {
      let filename: string;
      try { filename = decodeURIComponent(rawFile); } catch { throw new PrivateLibraryError('That is not a valid file path.'); }
      const buf = readPrivateFile(kind, name, filename);
      res.writeHead(200, {
        // Always a download, never a page: a stored .html must not run with this app's own rights.
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${filename.split('/').pop()}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
        'Content-Length': buf.length,
      });
      res.end(buf);
      return;
    }
    if (action === 'use' && method === 'POST') {
      await body();
      const used = await usePrivate(kind, name);
      const activated = used.activate ? await activateInstalled(kind, name) : null;
      return send({ item: getPrivate(kind, name), missing: used.missing, activated }, 201);
    }
    if (action === 'stop' && method === 'POST') {
      await body();
      return send({ ...stopUsing(kind, name), item: getPrivate(kind, name) });
    }
    if (action === 'publish' && method === 'POST') {
      const b = await body();
      if (b.confirm !== true) throw new PrivateLibraryError('Publishing makes it public. Send { "confirm": true } to do that.');
      return send(await publishPrivate(kind, name, { overwrite: b.overwrite === true }), 201);
    }
  }
  send({ error: 'Not found' }, 404);
}
