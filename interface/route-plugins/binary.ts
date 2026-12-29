/** Plugin "binary-routes". The Binary editor (/binary) and what it asks for. The files themselves are interface/workbench/binary-files.ts. */
import { isAutonomous, isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import { BINARY_PAGE } from '../binary-page.js';
import type { ServerPlugin, ServerRouteContext } from '../server-plugins.js';
import { BinaryError, BinaryFiles, MAX_CHANGED, MAX_READ } from '../workbench/binary-files.js';

/** Room for the new bytes as base64, with where each goes. */
const MAX_BODY = MAX_CHANGED * 2;

interface Body { action?: string; path?: string; stamp?: string; changes?: unknown; to?: string; find?: string; from?: number; back?: boolean }

/**
 * Who may use it: the owner or an admin, at this computer, asking by one of its own names. It reaches every file that
 * person can, and a web page elsewhere can point its own address at 127.0.0.1; its name gives that away.
 */
function refusal(c: ServerRouteContext): string | null {
  if (!isOwnerOrAdmin() || isAutonomous()) return 'Only the owner or an admin can use the binary editor.';
  if (!c.fromThisMachine(c.req) || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(c.req.headers.host ?? '')) return 'The binary editor only works on the computer NeuroClaw runs on.';
  return null;
}

/** Runs a handler for someone who may use it. A BinaryError is the person's to read. */
const guarded = (fn: (c: ServerRouteContext, files: BinaryFiles) => Promise<unknown>) => async (c: ServerRouteContext): Promise<boolean> => {
  const why = refusal(c);
  if (why) { c.sendJson(c.res, { error: why }, 403); return true; }
  try { c.sendJson(c.res, await fn(c, new BinaryFiles())); } catch (e) {
    if (e instanceof BinaryError) c.sendJson(c.res, { error: e.message }, 400); else c.server.sendError(c.res, e);
  }
  return true;
};

export const binaryRoutes: ServerPlugin = {
  id: 'binary-routes',
  description: 'The Binary editor: look at any file on this computer as bytes, and change it once you say so.',
  order: 191,
  routes: [
    {
      match: (pathname, method) => pathname === '/binary' && (method === 'GET' || method === 'HEAD'),
      handle: async ({ server, res }) => { server.sendHtml(res, BINARY_PAGE); return true; },
    },
    // GET /api/binary?path=/bin/ls : what the file is. ?folder=/bin : what is in a folder (empty: the home folder).
    {
      match: (pathname, method) => pathname === '/api/binary' && method === 'GET',
      handle: guarded(async (c, files) => {
        const q = c.url.searchParams;
        return q.has('folder') ? files.folder(q.get('folder')) : files.info(q.get('path'));
      }),
    },
    // Up to 256 KB of the file from byte `at` on, as base64.
    {
      match: (pathname, method) => pathname === '/api/binary/read' && method === 'GET',
      handle: guarded(async (c, files) => {
        const q = c.url.searchParams;
        return { data: (await files.read(q.get('path'), q.get('stamp'), Number(q.get('at')), Number(q.get('length') ?? MAX_READ))).toString('base64') };
      }),
    },
    // { action: "find", path, stamp, changes, find, from, back }, { action: "save", path, stamp, changes },
    // { action: "copy", path, stamp, changes, to }, { action: "undo", path, stamp }. A change is { at, remove, add }.
    {
      match: (pathname, method) => pathname === '/api/binary' && method === 'POST',
      handle: guarded(async (c, files) => {
        const b = ((await c.parseBody(c.req, MAX_BODY)) ?? {}) as Body;
        switch (b.action) {
          case 'find': {
            const gone = new AbortController();
            c.res.once('close', () => gone.abort());
            return { at: await files.find(b.path, b.stamp, b.changes, Buffer.from(String(b.find ?? ''), 'base64'), Number(b.from), b.back === true, gone.signal) };
          }
          case 'save': return files.save(b.path, b.stamp, b.changes);
          case 'copy': return files.copy(b.path, b.stamp, b.changes, b.to);
          case 'undo': return files.undo(b.path, b.stamp);
          default: throw new BinaryError('action must be find, save, copy or undo.');
        }
      }),
    },
  ],
  start: () => undefined,
};
